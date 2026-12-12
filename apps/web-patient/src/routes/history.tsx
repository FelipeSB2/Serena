import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger, Badge, Card } from '@serena/ui';
import { formatDateBR } from '@serena/contracts';
import {
  APPOINTMENT_STATUS_LABEL,
  fetchMyAppointments,
  fetchMyPurchases,
  formatWhenLocal,
} from '../api';

/** F3.4 — histórico REAL: atendimentos de /v1/appointments/me + pacotes de /me/purchases. */
const STATUS_TONE: Record<string, 'green' | 'orange' | 'neutral'> = {
  SCHEDULED: 'green',
  AWAITING_RESCHEDULE: 'orange',
  COMPLETED: 'green',
  NO_SHOW: 'orange',
  CANCELLED: 'neutral',
};

export function HistoryScreen() {
  const appointments = useQuery({ queryKey: ['my-appointments'], queryFn: fetchMyAppointments });
  const purchases = useQuery({ queryKey: ['my-purchases'], queryFn: fetchMyPurchases });

  return (
    <div className="flex flex-col gap-4 pt-4">
      <h1 className="font-brand text-2xl font-semibold text-ink">Meu histórico</h1>

      <Tabs defaultValue="atendimentos">
        <TabsList>
          <TabsTrigger value="atendimentos">Atendimentos</TabsTrigger>
          <TabsTrigger value="pacotes">Pacotes</TabsTrigger>
        </TabsList>

        <TabsContent value="atendimentos">
          {appointments.isLoading ? (
            <Card>
              <p className="text-sm text-ink-muted">Carregando…</p>
            </Card>
          ) : (appointments.data ?? []).length === 0 ? (
            <Card>
              <p className="text-sm text-ink-muted">
                Nenhum atendimento ainda — agende a sua primeira sessão.
              </p>
            </Card>
          ) : (
            <ul className="flex flex-col gap-3">
              {(appointments.data ?? []).map((entry) => (
                <li key={entry.appointmentId}>
                  <Card className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`grid size-6 place-items-center rounded-full text-xs font-bold text-white ${
                          entry.status === 'COMPLETED'
                            ? 'bg-success'
                            : entry.status === 'CANCELLED'
                              ? 'bg-ink-muted'
                              : 'bg-gold'
                        }`}
                      >
                        {entry.status === 'COMPLETED'
                          ? '✓'
                          : entry.status === 'CANCELLED'
                            ? '×'
                            : '↻'}
                      </span>
                      <div>
                        <p className="text-sm font-bold text-ink">
                          {formatWhenLocal(entry.startsAt)}
                        </p>
                        <p className="text-xs text-ink-muted">
                          Sessão de {entry.sessionDurationMin} min
                        </p>
                      </div>
                    </div>
                    <Badge tone={STATUS_TONE[entry.status] ?? 'neutral'}>
                      {APPOINTMENT_STATUS_LABEL[entry.status] ?? entry.status}
                    </Badge>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="pacotes">
          {purchases.isLoading ? (
            <Card>
              <p className="text-sm text-ink-muted">Carregando…</p>
            </Card>
          ) : (purchases.data ?? []).length === 0 ? (
            <Card>
              <p className="text-sm text-ink-muted">Você ainda não tem pacotes.</p>
            </Card>
          ) : (
            <ul className="flex flex-col gap-3">
              {(purchases.data ?? []).map((p) => (
                <li key={p.id}>
                  <Card className="flex items-center justify-between bg-cream">
                    <div>
                      <p className="text-sm font-bold text-ink">{p.terms.name}</p>
                      <p className="text-xs text-ink-muted">
                        {p.terms.sessions} sessões ·{' '}
                        {p.expiresAt
                          ? `válido até ${formatDateBR(p.expiresAt)}`
                          : 'aguardando pagamento'}
                      </p>
                    </div>
                    <Badge tone={p.status === 'ACTIVE' ? 'green' : 'neutral'}>{p.status}</Badge>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
