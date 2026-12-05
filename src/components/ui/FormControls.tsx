import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';

interface FormInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export const FormInput = forwardRef<HTMLInputElement, FormInputProps>(
  ({ label, hint, error, id, className = '', ...props }, ref) => {
    const inputId = id ?? props.name;
    return (
      <div className="min-w-0 space-y-1.5">
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-[#172033]"
        >
          {label}
        </label>
        <input
          ref={ref}
          id={inputId}
          className={`block w-full min-w-0 max-w-full min-h-[44px] rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#172033] placeholder:text-[#64748B]/70 transition-colors focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] ${
            error ? 'border-[#DC2626]' : 'border-[#E2E8F0]'
          } ${className}`}
          {...props}
        />
        {error ? (
          <p className="text-xs text-[#DC2626]">{error}</p>
        ) : hint ? (
          <p className="text-xs text-[#64748B]">{hint}</p>
        ) : null}
      </div>
    );
  }
);

FormInput.displayName = 'FormInput';

interface FormSelectOption {
  value: string;
  label: string;
}

interface FormSelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: FormSelectOption[];
  placeholder?: string;
  hint?: string;
  error?: string;
}

export const FormSelect = forwardRef<HTMLSelectElement, FormSelectProps>(
  ({ label, options, placeholder, hint, error, id, className = '', ...props }, ref) => {
    const selectId = id ?? props.name;
    return (
      <div className="min-w-0 space-y-1.5">
        <label
          htmlFor={selectId}
          className="block text-sm font-medium text-[#172033]"
        >
          {label}
        </label>
        <select
          ref={ref}
          id={selectId}
          className={`block w-full min-w-0 max-w-full min-h-[44px] rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#172033] transition-colors focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] ${
            error ? 'border-[#DC2626]' : 'border-[#E2E8F0]'
          } ${className}`}
          {...props}
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {error ? (
          <p className="text-xs text-[#DC2626]">{error}</p>
        ) : hint ? (
          <p className="text-xs text-[#64748B]">{hint}</p>
        ) : null}
      </div>
    );
  }
);

FormSelect.displayName = 'FormSelect';
