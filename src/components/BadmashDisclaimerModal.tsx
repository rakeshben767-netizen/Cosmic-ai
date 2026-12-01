import { Flame, ShieldAlert, X } from 'lucide-react';

interface BadmashDisclaimerModalProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function BadmashDisclaimerModal({
  open,
  onConfirm,
  onCancel,
}: BadmashDisclaimerModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Badmash Mode 15+ Disclaimer"
      data-testid="badmash-disclaimer-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#150c1d] p-5 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/20 text-rose-300">
              <Flame className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Badmash Mode · 15+ Notice
              </h2>
              <p className="font-mono text-[10px] text-rose-300 uppercase">
                Rated 15+ · Entertainment Only
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close Badmash disclaimer"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs leading-relaxed text-slate-300">
          <p>
            <strong className="text-white">Badmash Mode (15+)</strong> features street-smart
            Tapori-style comedy, witty sarcasm, and playful roasts purely for entertainment.
          </p>
          <p className="flex items-start gap-2 text-slate-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>
              You can switch back to Normal Mode anytime, or use the flag icon below any message to
              report or block an unwanted response.
            </span>
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
          >
            Stay in Normal Mode
          </button>
          <button
            type="button"
            onClick={onConfirm}
            data-testid="badmash-15plus-confirm"
            className="rounded-xl border border-rose-400/60 bg-gradient-to-r from-rose-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-lg hover:brightness-110"
          >
            I&apos;m 15+ · Enter Badmash Mode
          </button>
        </div>
      </div>
    </div>
  );
}
