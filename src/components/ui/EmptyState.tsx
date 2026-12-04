import type { ReactNode } from 'react';
import { Card } from './Card';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <Card padding="lg" className="text-center">
      <div className="mx-auto flex max-w-md flex-col items-center">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#EFF6FF] text-[#2563EB]">
          {icon}
        </div>
        <h3 className="font-display text-base font-semibold text-[#172033]">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">{description}</p>
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </Card>
  );
}
