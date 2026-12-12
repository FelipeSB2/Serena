import { cn } from '../lib/utils';

export interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  withWordmark?: boolean;
  tone?: 'dark' | 'light';
  className?: string;
}

/**
 * Marca ConexãoBem — lótus estilizada em traço (referência visual do usuário).
 * Cores orientadas a tokens (experiência Serena): segue `--color-primary`
 * (azul profundo) e realce em pêssego/sálvia sem valores fixos.
 * `tone="light"` para fundos escuros (sidebar do painel).
 */
export function Logo({ size = 'md', withWordmark = true, tone = 'dark', className }: LogoProps) {
  const stroke = tone === 'light' ? '#FAF8F2' : 'var(--color-primary)';
  const markSize = size === 'sm' ? 'size-7' : size === 'md' ? 'size-9' : 'size-14';
  const wordSize = size === 'lg' ? 'text-3xl' : 'text-xl';

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={markSize}>
        {/* Lótus: pétala central + laterais em arco, traço contínuo */}
        <path
          d="M24 8c3.2 4.2 4.8 8.4 4.8 12.6S27.2 28.6 24 31c-3.2-2.4-4.8-6.2-4.8-10.4S20.8 12.2 24 8Z"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M12.5 15.5c4.6 1.1 8 3.5 10 7.1 1.6 2.9 2 6 1.3 9.4M35.5 15.5c-4.6 1.1-8 3.5-10 7.1-1.6 2.9-2 6-1.3 9.4"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M7 26c3.4 5.4 8.4 8.6 15 9.6"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M41 26c-3.4 5.4-8.4 8.6-15 9.6"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M14 39.5c6.7 2.6 13.3 2.6 20 0"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
      {withWordmark ? (
        <span
          className={cn('font-brand font-semibold tracking-tight', wordSize)}
          style={{ color: tone === 'light' ? '#FAF8F2' : 'var(--color-primary)' }}
        >
          Conexão
          <span className={tone === 'light' ? 'text-peach-soft' : 'text-primary-soft'}>Bem</span>
        </span>
      ) : null}
    </span>
  );
}
