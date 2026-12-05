import { AlertTriangle, CheckCircle2, Clock, Info, XCircle } from 'lucide-react';

export type StatusTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'purple'
  | 'neutral';

interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  withIcon?: boolean;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'border-emerald-200 bg-emerald-50 text-[#16A34A]',
  warning: 'border-amber-200 bg-amber-50 text-[#D97706]',
  danger: 'border-red-200 bg-red-50 text-[#DC2626]',
  info: 'border-blue-200 bg-[#EFF6FF] text-[#2563EB]',
  purple: 'border-purple-200 bg-purple-50 text-[#7E22CE]',
  neutral: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]',
};

function renderToneIcon(tone: StatusTone) {
  const props = { className: 'h-3.5 w-3.5 shrink-0', 'aria-hidden': true as const };
  switch (tone) {
    case 'success':
      return <CheckCircle2 {...props} />;
    case 'warning':
      return <AlertTriangle {...props} />;
    case 'danger':
      return <XCircle {...props} />;
    case 'info':
      return <Info {...props} />;
    case 'purple':
      return <Clock {...props} />;
    default:
      return <Clock {...props} />;
  }
}

export function StatusBadge({
  label,
  tone = 'neutral',
  withIcon = true,
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {withIcon ? renderToneIcon(tone) : null}
      <span>{label}</span>
    </span>
  );
}
