import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  inputClassName?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  className = '',
  inputClassName,
  disabled,
  ...rest
}) => {
  const [visible, setVisible] = useState(false);

  const baseInputClass =
    inputClassName ||
    className ||
    'w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none';

  return (
    <div className="relative flex items-center w-full">
      <input
        {...rest}
        disabled={disabled}
        type={visible ? 'text' : 'password'}
        className={`${baseInputClass} pr-11`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
        className="absolute right-1 inset-y-1 min-w-[38px] min-h-[34px] px-2 rounded flex items-center justify-center text-dark-on-surface-variant hover:text-[#F5C518] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C518] transition-colors cursor-pointer touch-manipulation disabled:opacity-40"
      >
        {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
      </button>
    </div>
  );
};
