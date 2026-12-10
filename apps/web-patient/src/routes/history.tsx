import { Tabs, TabsContent, TabsList, TabsTrigger, Badge, Card, DemoBadge } from '@serena/ui';
import { fixtureHistory, formatDateBR } from '@serena/contracts';

/** Referência "Meu histórico" — tabs Atendimentos/Pacotes (demo até Fases 3–4). */
export function HistoryScreen() {
  return (
    <div className="flex flex-col gap-4 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="font-brand text-2xl font-semibold text-ink">Meu histórico</h1>
        <DemoBadge />
      </div>

      <Tabs defaultValue="atendimentos">
        <TabsList>
          <TabsTrigger value="atendimentos">Atendimentos</TabsTrigger>
          <TabsTrigger value="pacotes">Pacotes</TabsTrigger>
        </TabsList>

        <TabsContent value="atendimentos">
          <ul className="flex flex-col gap-3">
            {fixtureHistory.map((entry) => (
              <li key={entry.id}>
                <Card className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`grid size-6 place-items-center rounded-full text-xs font-bold text-white ${
                        entry.status === 'Realizado' ? 'bg-success' : 'bg-gold'
                      }`}
                    >
                      {entry.status === 'Realizado' ? '✓' : '↻'}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-ink">
                        {entry.date} • {entry.time}
                      </p>
                      <p className="text-xs text-ink-muted">{entry.professionalName}</p>
                    </div>
                  </div>
                  <Badge tone={entry.status === 'Realizado' ? 'green' : 'orange'}>
                    {entry.status}
                  </Badge>
                </Card>
              </li>
            ))}
          </ul>
        </TabsContent>

        <TabsContent value="pacotes">
          <Card className="flex items-center justify-between bg-cream">
            <div>
              <p className="text-sm font-bold text-ink">Pacote Essencial</p>
              <p className="text-xs text-ink-muted">
                4 sessões • Válido até {formatDateBR('2026-04-15')}
              </p>
            </div>
            <Badge tone="green">Ativo</Badge>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
