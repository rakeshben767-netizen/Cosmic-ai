import { ShieldCheck, Trash2, X } from 'lucide-react';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
  onOpenDeleteAccount?: () => void;
}

export function PrivacyPolicyModal({
  open,
  onClose,
  onOpenDeleteAccount,
}: PrivacyPolicyModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="COSMIC AI Privacy Policy"
      data-testid="privacy-policy-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="flex max-h-[86vh] w-full max-w-lg flex-col rounded-2xl border border-white/15 bg-[#121625] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Privacy &amp; Play Data Safety
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                com.cosmicai.app · Effective Nov 29, 2026
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy policy"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="cosmic-scroll space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-slate-300">
          <section>
            <h3 className="mb-1 font-semibold text-sky-300">1. Voice &amp; Text Processing</h3>
            <p>
              Messages and active voice audio you submit are sent securely over HTTPS/WSS to our
              backend server for AI response generation and live web search. Microphone audio is
              captured only while Voice Mode or voice dictation is turned on.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-sky-300">
              2. Advertising ID &amp; Unity Ads
            </h3>
            <p>
              COSMIC AI uses Unity Ads to show rewarded ads. Unity Ads may access the Android
              Advertising ID (AD_ID) and device interaction signals to serve ads and prevent
              invalid traffic.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-sky-300">
              3. Permissions (Microphone &amp; Contacts)
            </h3>
            <p>
              Microphone access powers live voice chat; Contacts access runs strictly on-device when
              you ask Cosmic to find someone for WhatsApp drafts or opening the system phone dialer.
              Declining either permission keeps text chat fully functional.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-sky-300">
              4. Firebase Auth, Analytics &amp; Cloud Sync
            </h3>
            <p>
              Optional Google Sign-In or Phone Login syncs chat history and subscription status to
              your private Firebase record. Analytics and error telemetry monitor app stability and
              reduce crashes.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-sky-300">
              5. Age Guidance (15+ for Badmash Mode)
            </h3>
            <p>
              COSMIC AI is intended for ages 13+, and Badmash Mode carries a{' '}
              <strong className="text-white">15+</strong> tag for witty Tapori-style entertainment
              roasts. You can report or block any response using the flag icon below each message.
            </p>
          </section>

          <section>
            <h3 className="mb-1 font-semibold text-sky-300">6. Support &amp; Data Deletion</h3>
            <p>
              Use Account &amp; Data Controls anytime to delete your account and clear all local and
              cloud chat history, or contact{' '}
              <span className="font-mono text-white">watchrewards99@gmail.com</span>.
            </p>
          </section>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/10 px-5 py-3">
          {onOpenDeleteAccount ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDeleteAccount();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Account / Clear Data</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
