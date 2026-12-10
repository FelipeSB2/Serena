import { useState } from 'react';
import { fixtureNotifications } from '@serena/contracts';
import { Bell, CalendarDays, CreditCard, TriangleAlert } from 'lucide-react';
import { Card, DemoBadge } from '@serena/ui';
import { cn } from '@serena/ui';

const ICONS = {
  calendar: CalendarDays,
  card: CreditCard,
  bell: Bell,
  alert: TriangleAlert,
} as const;

const TONES = {
  purple: 'bg-purple/15 text-purple',
  green: 'bg-block-green text-primary',
  teal: 'bg-teal/15 text-teal',
  orange: 'bg-alert/15 text-alert',
} as const;

/** Referência "Notificações" — feed do painel (in-app é Fase 6). */
export function NotificationsScreen() {
  const [allRead, setAllRead] = useState(false);

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="font-brand text-3xl font-semibold text-ink">Notificações</h1>
        <DemoBadge />
      </div>

      <button
        type="button"
        onClick={() => setAllRead(true)}
        className="self-start text-sm font-bold text-primary underline"
      >
        Marcar todas como lidas
      </button>

      <ul className="flex flex-col gap-3">
        {fixtureNotifications.map((n) => {
          const Icon = ICONS[n.icon];
          return (
            <li key={n.id}>
              <Card
                className={cn(
                  'flex items-start justify-between gap-4 transition-opacity',
                  allRead && 'opacity-60',
                )}
              >
                <div className="flex items-start gap-4">
                  <span
                    className={cn(
                      'grid size-10 shrink-0 place-items-center rounded-full',
                      TONES[n.tone],
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-ink">{n.title}</p>
                    <p className="text-xs text-ink-muted">{n.detail}</p>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-ink-muted">{n.when}</span>
              </Card>
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-ink-muted">
        Notificações in-app entram na Fase 6 (canais e preferências do módulo{' '}
        <code>notifications</code>).
      </p>
    </div>
  );
}
