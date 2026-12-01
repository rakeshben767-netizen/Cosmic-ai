import { useState } from 'react';
import { Ban, Flag, ShieldAlert, X } from 'lucide-react';
import type { SafetyReportReason, TranscriptEntry } from '../types/cosmic.ts';

interface ReportResponseModalProps {
  target: TranscriptEntry | null;
  onClose: () => void;
  onSubmit: (payload: {
    entry: TranscriptEntry;
    reason: SafetyReportReason;
    actionTaken: 'report' | 'block';
  }) => void;
}

const REPORT_REASONS: SafetyReportReason[] = [
  'Offensive or inappropriate',
  'Inaccurate information',
  'Spam or repetitive',
  'Other safety concern',
];

export function ReportResponseModal({
  target,
  onClose,
  onSubmit,
}: ReportResponseModalProps) {
  const [reason, setReason] = useState<SafetyReportReason>('Offensive or inappropriate');

  if (!target) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Report or Block AI Response"
      data-testid="report-response-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121625] p-5 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-sm font-bold text-white">
              Report or Block Response
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-3 line-clamp-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-slate-300">
          &ldquo;{target.text}&rdquo;
        </p>

        <div className="space-y-1.5">
          {REPORT_REASONS.map((opt) => (
            <label
              key={opt}
              className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs transition-colors ${
                reason === opt
                  ? 'border-sky-400/60 bg-sky-500/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              <input
                type="radio"
                name="safety-report-reason"
                checked={reason === opt}
                onChange={() => setReason(opt)}
                className="accent-sky-400"
              />
              <span>{opt}</span>
            </label>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSubmit({ entry: target, reason, actionTaken: 'report' })}
            data-testid="submit-report-only"
            className="flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/30"
          >
            <Flag className="h-3.5 w-3.5" />
            <span>Report</span>
          </button>
          <button
            type="button"
            onClick={() => onSubmit({ entry: target, reason, actionTaken: 'block' })}
            data-testid="submit-report-and-block"
            className="flex items-center gap-1.5 rounded-xl border border-red-400/60 bg-red-600/80 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-500"
          >
            <Ban className="h-3.5 w-3.5" />
            <span>Block &amp; Hide</span>
          </button>
        </div>
      </div>
    </div>
  );
}
