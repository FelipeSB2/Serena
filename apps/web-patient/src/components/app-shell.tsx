import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { CalendarDays, Clock3, Feather, House, UserRound } from 'lucide-react';
import { useAuth } from '../auth';
import { Logo } from '@serena/ui';
import { LiquidField } from '../experience/liquid';
import { useExperience } from '../experience/settings';
import { useLiquidPress } from '../experience/press';
import { feedback } from '../experience/feedback';

const NAV = [
  { to: '/', label: 'Início', icon: House },
  { to: '/agendar', label: 'Agenda', icon: CalendarDays },
  { to: '/reflexoes', label: 'Reflexões', icon: Feather },
  { to: '/historico', label: 'Histórico', icon: Clock3 },
  { to: '/perfil', label: 'Perfil', icon: UserRound },
] as const;

/**
 * Shell do paciente — experiência Serena (plano de experiência §5):
 * campo líquido ambiente atrás do conteúdo, superfícies de vidro e
 * navegação inferior orgânica (pill ativo com física de mola + onda no toque).
 * Som de navegação sutil quando habilitado nas preferências.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const { effectiveAnimations } = useExperience();
  const navPress = useLiquidPress();

  // Som/tátil de navegação (opcional) a cada troca de rota interna.
  useEffect(() => {
    if (location.pathname !== '/entrar') feedback('navigation');
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <LiquidField animated={effectiveAnimations} />
        <p className="text-sm font-semibold text-ink-muted">Carregando…</p>
      </div>
    );
  }

  if (!user) {
    // Rotas públicas cuidam do próprio layout; o shell só protege as internas.
    // O campo líquido continua presente — acolhimento começa antes do login.
    return (
      <div className="relative min-h-dvh">
        <LiquidField animated={effectiveAnimations} />
        {children}
      </div>
    );
  }

  const isActive = (to: string) =>
    to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);

  return (
    <div className="relative flex min-h-dvh flex-col">
      <LiquidField animated={effectiveAnimations} />

      <header className="sticky top-0 z-10 bg-glass px-5 py-4">
        <div className="mx-auto flex w-full max-w-lg items-center justify-between">
          <Logo size="sm" />
          <button
            type="button"
            onClick={() => void logout()}
            className="press-spring rounded-pill px-3 py-1.5 text-xs font-bold text-ink-muted hover:bg-ink/5 hover:text-ink"
          >
            Sair
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-5 pb-32 pt-2">
        <div key={location.pathname} className={effectiveAnimations ? 'animate-rise' : undefined}>
          {children}
        </div>
      </main>

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-10 bg-glass-strong border-t border-white/50 pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto flex max-w-lg items-stretch justify-between px-2 py-2">
          {NAV.map(({ to, label, icon: Icon }) => {
            const active = isActive(to);
            return (
              <li key={to} className="flex-1">
                <Link
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  {...navPress}
                  className={`press-spring relative flex flex-col items-center gap-1 overflow-hidden rounded-2xl py-1.5 text-[11px] font-semibold transition-all duration-300 ${
                    active
                      ? 'bg-gradient-ocean text-white shadow-soft'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                  style={
                    active && effectiveAnimations
                      ? { transitionTimingFunction: 'var(--ease-spring)' }
                      : undefined
                  }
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
