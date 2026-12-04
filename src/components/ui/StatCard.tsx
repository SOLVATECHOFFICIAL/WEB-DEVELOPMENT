import type { ReactNode } from 'react';
import { Card } from './Card';

export interface StatCardProps {
  label: string;
  value: string | number;
  helper?: string;
  icon?: ReactNode;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  loading?: boolean;
}

const TONE_ICON_CLASSES: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'bg-[#F8FAFC] text-[#102A43] border-[#E2E8F0]',
  primary: 'bg-[#EFF6FF] text-[#2563EB] border-[#DBEAFE]',
  success: 'bg-emerald-50 text-[#16A34A] border-emerald-200',
  warning: 'bg-amber-50 text-[#D97706] border-amber-200',
  danger: 'bg-red-50 text-[#DC2626] border-red-200',
};

export function StatCard({
  label,
  value,
  helper,
  icon,
  tone = 'default',
  loading = false,
}: StatCardProps) {
  return (
    <Card padding="md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[#64748B] truncate">{label}</p>
          {loading ? (
            <div className="mt-2.5 h-8 w-20 animate-pulse rounded-md bg-slate-200" />
          ) : (
            <p className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#172033] tabular-nums sm:text-[28px]">
              {value}
            </p>
          )}
          {helper ? (
            <p className="mt-1.5 text-xs text-[#64748B]">{helper}</p>
          ) : null}
        </div>
        {icon ? (
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${TONE_ICON_CLASSES[tone]}`}
          >
            {icon}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function StatGrid({
  children,
  columns = 4,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4;
}) {
  const colClass =
    columns === 2
      ? 'sm:grid-cols-2'
      : columns === 3
        ? 'sm:grid-cols-2 lg:grid-cols-3'
        : 'sm:grid-cols-2 xl:grid-cols-4';

  return <div className={`grid grid-cols-1 gap-4 ${colClass}`}>{children}</div>;
}
