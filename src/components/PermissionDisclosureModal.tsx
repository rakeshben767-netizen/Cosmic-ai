import { Contact, Eye, Layers, Mic, Phone, ShieldCheck, X } from 'lucide-react';

export type PermissionDisclosureKind =
  | 'microphone'
  | 'contacts'
  | 'accessibility'
  | 'overlay'
  | 'screen_capture'
  | 'call_phone'
  | 'notifications';

interface PermissionDisclosureModalProps {
  kind: PermissionDisclosureKind | null;
  onAllow: () => void;
  onDecline: () => void;
}

const DISCLOSURE_COPY: Record<
  PermissionDisclosureKind,
  { title: string; primaryText: string; safeguardText: string }
> = {
  microphone: {
    title: 'Why COSMIC AI needs Microphone',
    primaryText:
      'COSMIC AI uses your Microphone only when you start Cosmic Ball live voice mode or tap voice commands.',
    safeguardText:
      'Audio is never recorded secretly in the background. If you decline, text chat and controls continue working.',
  },
  contacts: {
    title: 'Why COSMIC AI needs Contacts',
    primaryText:
      'COSMIC AI checks your Contacts strictly on-device only when you ask to call or message a saved contact.',
    safeguardText:
      'Contacts are never uploaded in bulk, and ambiguous contact names always ask for clarification.',
  },
  accessibility: {
    title: 'Why COSMIC AI needs Accessibility',
    primaryText:
      'Accessibility allows COSMIC AI to read visible non-password screen content, tap buttons, scroll, and complete multi-step tasks.',
    safeguardText:
      'Password fields, lock screens, OTPs, and blocked banking/UPI apps are strictly skipped and never inspected.',
  },
  overlay: {
    title: 'Why COSMIC AI needs Display Over Apps',
    primaryText:
      'Overlay permission displays a small draggable assistant pill with mic status and an immediate STOP button while automating.',
    safeguardText: 'You can drag, hide, or stop the overlay at any moment.',
  },
  screen_capture: {
    title: 'Why COSMIC AI requests Screen Capture',
    primaryText:
      'Screen capture or recording is started only when you explicitly ask COSMIC to inspect or record your screen.',
    safeguardText:
      'Android shows a system consent prompt per session and you can stop immediately from the notification or Hub.',
  },
  call_phone: {
    title: 'Why COSMIC AI requests Phone Call access',
    primaryText:
      'Allows placing confirmed voice calls directly after you confirm the contact and number.',
    safeguardText:
      'COSMIC never dials without confirmation. If declined, the standard phone dialer opens safely.',
  },
  notifications: {
    title: 'Why COSMIC AI needs Notifications',
    primaryText:
      'Shows the persistent foreground assistant notification with a one-tap STOP button during active background tasks.',
    safeguardText: 'Required on Android 13+ for transparent background assistant controls.',
  },
};

export function PermissionDisclosureModal({
  kind,
  onAllow,
  onDecline,
}: PermissionDisclosureModalProps) {
  if (!kind) return null;

  const copy = DISCLOSURE_COPY[kind];

  const renderIcon = () => {
    switch (kind) {
      case 'microphone':
        return <Mic className="h-4.5 w-4.5" />;
      case 'contacts':
        return <Contact className="h-4.5 w-4.5" />;
      case 'accessibility':
        return <Eye className="h-4.5 w-4.5" />;
      case 'overlay':
        return <Layers className="h-4.5 w-4.5" />;
      case 'call_phone':
        return <Phone className="h-4.5 w-4.5" />;
      default:
        return <ShieldCheck className="h-4.5 w-4.5" />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
      data-testid="permission-disclosure-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-sky-400/35 bg-[#101627] p-5 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-300">
              {renderIcon()}
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-white">{copy.title}</h2>
              <p className="font-mono text-[10px] text-sky-300 uppercase">Permission Disclosure</p>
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
          <p>{copy.primaryText}</p>
          <p className="flex items-start gap-2 text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{copy.safeguardText}</span>
          </p>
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
