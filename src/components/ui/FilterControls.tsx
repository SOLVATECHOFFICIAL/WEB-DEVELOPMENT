import type { ReactNode } from 'react';

export interface FilterOption {
  value: string;
  label: string;
}

interface SegmentedFilterProps {
  options: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}

export function SegmentedFilter({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedFilterProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className={`min-h-[36px] max-w-full truncate rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer sm:px-3 ${
              active
                ? 'bg-white text-[#102A43] shadow-xs border border-[#E2E8F0]'
                : 'text-[#64748B] hover:text-[#172033]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface SelectFilterProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  className?: string;
}

export function SelectFilter({
  label,
  value,
  onChange,
  options,
  className = '',
}: SelectFilterProps) {
  return (
    <div className={`min-w-0 max-w-full ${className}`}>
      <label className="sr-only">{label}</label>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="block min-h-[44px] w-full min-w-0 max-w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#172033] transition-colors focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      {children}
    </div>
  );
}
