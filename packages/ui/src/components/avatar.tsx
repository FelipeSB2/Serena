import { cn } from '../lib/utils';

const AVATAR_TONES = [
  'bg-primary/15 text-primary',
  'bg-block-blue text-[var(--color-primary)]',
  'bg-purple/15 text-purple',
  'bg-teal/15 text-teal',
  'bg-gold/20 text-[var(--color-gold)]',
] as const;

export interface AvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** Iniciais sobre tonalidade determinística — sem foto (LGPD-friendly). */
export function Avatar({ name, size = 'md', className }: AvatarProps) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  const tone = AVATAR_TONES[hash % AVATAR_TONES.length]!;

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full font-bold',
        size === 'sm' && 'size-8 text-xs',
        size === 'md' && 'size-10 text-sm',
        size === 'lg' && 'size-16 text-xl',
        tone,
        className,
      )}
    >
      {initials}
    </span>
  );
}
