import { useId, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../lib/utils';

export interface FieldProps {
  label: string;
  error?: string | null;
  hint?: string;
  children: (id: string) => React.ReactNode;
}

/** Label + controle + erro/hint — sempre pareados por id (acessibilidade). */
export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex w-full flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p role="alert" className="text-xs font-medium text-alert">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  icon?: React.ReactNode;
}

export function Input({ invalid, icon, className, type, ...rest }: InputProps) {
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const resolvedType = isPassword && revealed ? 'text' : type;

  return (
    <div className="relative flex w-full items-center">
      {icon ? (
        <span aria-hidden="true" className="pointer-events-none absolute left-4 text-ink-muted">
          {icon}
        </span>
      ) : null}
      <input
        type={resolvedType}
        aria-invalid={invalid ?? undefined}
        className={cn(
          'h-11 w-full rounded-pill bg-white text-sm text-ink placeholder:text-ink-muted/70',
          'border border-ink/10 shadow-soft transition-colors focus:border-primary',
          icon ? 'pl-11' : 'pl-4',
          isPassword ? 'pr-11' : 'pr-4',
          invalid && 'border-alert focus:border-alert',
          className,
        )}
        {...rest}
      />
      {isPassword ? (
        <button
          type="button"
          onClick={() => setRevealed((v) => !v)}
          aria-label={revealed ? 'Ocultar senha' : 'Mostrar senha'}
          className="absolute right-3 grid size-8 place-items-center rounded-full text-ink-muted hover:text-ink"
        >
          {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      ) : null}
    </div>
  );
}
