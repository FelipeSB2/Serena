import type { ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import {
  Bell,
  CalendarDays,
  ChartPie,
  CreditCard,
  LogOut,
  Package2,
  ScrollText,
  Settings,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../auth';
import { Avatar, Logo } from '@serena/ui';

const NAV = [
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/pacientes', label: 'Pacientes', icon: UsersRound },
  { to: '/pacotes', label: 'Pacotes', icon: Package2 },
  { to: '/pagamentos', label: 'Pagamentos', icon: CreditCard },
  { to: '/relatorios', label: 'Relatórios', icon: ChartPie },
  { to: '/auditoria', label: 'Auditoria', icon: ScrollText },
  { to: '/privacidade', label: 'Privacidade', icon: ShieldCheck },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
] as const;

/** Sidebar escura da referência: logo, menu em pill e rodapé com usuário + sair. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-surface">
        <p className="text-sm font-semibold text-ink-muted">Carregando…</p>
      </div>
    );
  }

  if (!user) return <>{children}</>;

  return (
    <div className="flex min-h-dvh bg-surface">
      <aside className="flex w-64 shrink-0 flex-col bg-primary px-4 py-6 text-white">
        <div className="flex items-center justify-between px-2 pb-8">
          <Logo tone="light" />
          <Link
            to="/notificacoes"
            aria-label="Notificações"
            className="relative grid size-9 place-items-center rounded-pill text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Bell className="size-4.5" aria-hidden="true" />
            <span
              aria-hidden="true"
              className="absolute right-2.5 top-2 size-1.5 rounded-full bg-gold"
            />
          </Link>
        </div>

        <nav aria-label="Menu do painel" className="flex-1">
          <ul className="flex flex-col gap-1">
            {NAV.map(({ to, label, icon: Icon }) => {
              const active = location.pathname.startsWith(to);
              return (
                <li key={to}>
                  <Link
                    to={to}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 rounded-pill px-4 py-2.5 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-block-green/60 text-white'
                        : 'text-white/70 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="size-4.5" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-6 border-t border-white/15 pt-4">
          <div className="flex items-center gap-3 px-2">
            <Avatar name={user.name} size="sm" className="bg-white/15 text-white" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{user.name}</p>
              <p className="text-xs text-white/60">Psicóloga</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-3 flex w-full items-center gap-3 rounded-pill px-4 py-2 text-sm font-semibold text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sair
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-8 py-8">{children}</main>
    </div>
  );
}
