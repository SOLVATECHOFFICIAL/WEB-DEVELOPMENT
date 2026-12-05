import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { WebdevMarkLoader } from './Loading';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success' | 'muted';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#2563EB] text-white hover:bg-[#1D4ED8] border border-[#2563EB] shadow-xs',
  secondary:
    'bg-[#102A43] text-white hover:bg-[#172033] border border-[#102A43] shadow-xs',
  outline:
    'bg-white text-[#172033] hover:bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#CBD5E1]',
  ghost:
    'bg-transparent text-[#172033] hover:bg-[#EFF6FF] hover:text-[#2563EB] border border-transparent',
  danger:
    'bg-[#DC2626] text-white hover:bg-[#B91C1C] border border-[#DC2626] shadow-xs',
  success:
    'bg-[#16A34A] text-white hover:bg-[#15803D] border border-[#16A34A] shadow-xs',
  muted:
    'bg-[#E2E8F0] text-[#475569] hover:bg-[#CBD5E1] border border-[#CBD5E1] shadow-none',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-3.5 py-2 text-xs',
  md: 'min-h-[44px] px-5 py-2.5 text-sm',
  lg: 'min-h-[48px] px-6 py-3 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  const loaderTone =
    variant === 'outline' || variant === 'ghost' || variant === 'muted'
      ? 'brand'
      : 'white';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex max-w-full items-center justify-center gap-2 rounded-lg text-center font-medium whitespace-normal sm:whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 disabled:opacity-55 disabled:pointer-events-none cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {loading ? <WebdevMarkLoader size="xs" tone={loaderTone} /> : null}
      {children}
    </button>
  );
}
