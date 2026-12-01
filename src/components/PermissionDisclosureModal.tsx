import { Contact, Mic, ShieldCheck, X } from 'lucide-react';

export type PermissionDisclosureKind = 'microphone' | 'contacts';

interface PermissionDisclosureModalProps {
  kind: PermissionDisclosureKind | null;
  onAllow: () => void;
  onDecline: () => void;
}

export function PermissionDisclosureModal({
  kind,
  onAllow,
  onDecline,
}: PermissionDisclosureModalProps) {
  if (!kind) return null;

  const isMic = kind === 'microphone';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isMic ? 'Microphone Permission Disclosure' : 'Contacts Permission Disclosure'}
      data-testid="permission-disclosure-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-sky-400/35 bg-[#101627] p-5 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-300">
              {isMic ? <Mic className="h-4.5 w-4.5" /> : <Contact className="h-4.5 w-4.5" />}
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                {isMic ? 'Why COSMIC AI needs Microphone' : 'Why COSMIC AI needs Contacts'}
              </h2>
              <p className="font-mono text-[10px] text-sky-300 uppercase">
                Permission Disclosure
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDecline}
            aria-label="Decline permission disclosure"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-3.5 text-xs leading-relaxed text-slate-300">
          {isMic ? (
            <>
              <p>
                COSMIC AI uses your <strong className="text-white">Microphone</strong> only when
                you start Cosmic Ball live voice mode or tap the voice typing mic button.
              </p>
              <p className="flex items-start gap-2 text-slate-300">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  Audio is never recorded in the background. If you decline, text chat still works
                  smoothly.
                </span>
              </p>
            </>
          ) : (
            <>
              <p>
                COSMIC AI checks your <strong className="text-white">Contacts</strong> strictly
                on-device only when you explicitly ask to message or dial a saved contact.
              </p>
              <p className="flex items-start gap-2 text-slate-300">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  Contacts are never uploaded in bulk, and phone actions open your standard dialer
                  for confirmation. If you decline, all other features continue working smoothly.
                </span>
              </p>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onDecline}
            data-testid="permission-disclosure-decline"
            className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/10"
          >
            Continue Without
          </button>
          <button
            type="button"
            onClick={onAllow}
            data-testid="permission-disclosure-allow"
            className="rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            Continue &amp; Allow
          </button>
        </div>
      </div>
    </div>
  );
}
