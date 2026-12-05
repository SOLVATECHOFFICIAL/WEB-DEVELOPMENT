import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
}

const PADDING_CLASSES = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Card({
  children,
  className = '',
  padding = 'md',
  interactive = false,
}: CardProps) {
  return (
    <div
      className={`min-w-0 max-w-full rounded-xl border border-[#E2E8F0] bg-white transition-all duration-200 ${
        interactive
          ? 'hover:border-[#CBD5E1] hover:shadow-sm'
          : ''
      } ${PADDING_CLASSES[padding]} ${className}`}
    >
      {children}
    </div>
  );
}

interface SectionCardProps {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  noBodyPadding?: boolean;
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className = '',
  noBodyPadding = false,
}: SectionCardProps) {
  return (
    <Card padding="none" className={className}>
      <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold leading-snug text-[#172033]">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs text-[#64748B]">{description}</p>
          ) : null}
        </div>
        {action ? <div className="min-w-0 max-w-full shrink-0">{action}</div> : null}
      </div>
      <div className={noBodyPadding ? '' : 'p-4 sm:p-6'}>{children}</div>
    </Card>
  );
}
