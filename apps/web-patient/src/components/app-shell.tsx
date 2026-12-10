import type { ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { CalendarDays, Clock3, House, UserRound } from 'lucide-react';
import { useAuth } from '../auth';
import { Logo } from '@serena/ui';

const NAV = [
  { to: '/', label: 'Início', icon: House },
  { to: '/agendar', label: 'Agenda', icon: CalendarDays },
  { to: '/historico', label: 'Histórico', icon: Clock3 },
  { to: '/perfil', label: 'Perfil', icon: UserRound },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-surface">
        <p className="text-sm font-semibold text-ink-muted">Carregando…</p>
      </div>
    );
  }

  if (!user) {
    // Rotas públicas cuidam do próprio layout; o shell só protege as internas.
    return <>{children}</>;
  }

  const isActive = (to: string) =>
    to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-surface/90 px-5 py-4 backdrop-blur">
        <Logo size="sm" />
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-pill px-3 py-1.5 text-xs font-bold text-ink-muted hover:bg-ink/5 hover:text-ink"
        >
          Sair
        </button>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-5 pb-28 pt-2">{children}</main>

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-ink/8 bg-card/95 backdrop-blur"
      >
        <ul className="mx-auto flex max-w-lg items-stretch justify-between px-2 py-2">
          {NAV.map(({ to, label, icon: Icon }) => {
            const active = isActive(to);
            return (
              <li key={to} className="flex-1">
                <Link
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col items-center gap-1 rounded-2xl py-1.5 text-[11px] font-semibold transition-colors ${
                    active ? 'text-primary' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
