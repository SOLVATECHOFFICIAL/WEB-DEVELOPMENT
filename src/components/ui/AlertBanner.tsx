import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

interface AlertBannerProps {
  tone?: AlertTone;
  title?: string;
  message: string;
  action?: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<AlertTone, string> = {
  error: 'border-red-200 bg-red-50 text-[#991B1B]',
  warning: 'border-amber-200 bg-amber-50 text-[#92400E]',
  success: 'border-emerald-200 bg-emerald-50 text-[#166534]',
  info: 'border-blue-200 bg-[#EFF6FF] text-[#1E40AF]',
};

const ICON_COLORS: Record<AlertTone, string> = {
  error: 'text-[#DC2626]',
  warning: 'text-[#D97706]',
  success: 'text-[#16A34A]',
  info: 'text-[#2563EB]',
};

function renderAlertIcon(tone: AlertTone) {
  const cls = `mt-0.5 h-4 w-4 shrink-0 ${ICON_COLORS[tone]}`;
  switch (tone) {
    case 'error':
      return <AlertCircle className={cls} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className={cls} aria-hidden="true" />;
    case 'success':
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    default:
      return <Info className={cls} aria-hidden="true" />;
  }
}

export function AlertBanner({
  tone = 'info',
  title,
  message,
  action,
  className = '',
}: AlertBannerProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs leading-relaxed ${TONE_STYLES[tone]} ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {renderAlertIcon(tone)}
        <div className="min-w-0 flex-1">
          {title ? <p className="font-semibold">{title}</p> : null}
          <p className={title ? 'mt-0.5' : ''}>{message}</p>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
