import { formatBRL, fixtureReport } from '@serena/contracts';
import { Card, CardTitle, DemoBadge } from '@serena/ui';
import { CalendarDays, CircleDollarSign, UsersRound } from 'lucide-react';

/** Referência "Relatórios": 3 KPIs + gráfico de linha SVG (demo até a Fase 5). */
export function ReportsScreen() {
  const report = fixtureReport;

  const kpis = [
    { icon: CalendarDays, value: String(report.appointments), label: 'Atendimentos' },
    { icon: UsersRound, value: String(report.activePatients), label: 'Pacientes Ativos' },
    { icon: CircleDollarSign, value: formatBRL(report.revenueCents), label: 'Receita Total' },
  ] as const;

  const series = report.series;
  const max = Math.max(...series.map((s) => s.count));
  const width = 560;
  const height = 200;
  const pad = 36;
  const stepX = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;

  const points = series.map((s, i) => ({
    x: pad + i * stepX,
    y: height - pad - (s.count / max) * (height - pad * 2),
    ...s,
  }));

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${points[points.length - 1]!.x},${height - pad} L${points[0]!.x},${height - pad} Z`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Relatórios</h1>
        <div className="flex items-center gap-3">
          <DemoBadge />
          <div className="flex items-center gap-2 rounded-pill border border-ink/10 bg-white px-4 py-2 text-sm font-bold text-ink">
            {report.period}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {kpis.map(({ icon: Icon, value, label }) => (
          <Card key={label} className="flex items-center gap-4">
            <span className="grid size-12 place-items-center rounded-full bg-block-green text-primary">
              <Icon className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-2xl font-bold text-ink">{value}</p>
              <p className="text-xs font-semibold text-ink-muted">{label}</p>
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <CardTitle>Evolução dos Atendimentos</CardTitle>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="mt-4 w-full"
          role="img"
          aria-label={`Atendimentos por mês: ${series.map((s) => `${s.month} ${s.count}`).join(', ')}`}
        >
          <defs>
            <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2e9e6b" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#2e9e6b" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* linhas-guia */}
          {[0, 0.5, 1].map((t) => (
            <line
              key={t}
              x1={pad}
              x2={width - pad}
              y1={height - pad - t * (height - pad * 2)}
              y2={height - pad - t * (height - pad * 2)}
              stroke="#1c2b2412"
              strokeDasharray="4 6"
            />
          ))}

          <path d={areaPath} fill="url(#areaFill)" />
          <path d={linePath} fill="none" stroke="#2e9e6b" strokeWidth="3" strokeLinecap="round" />

          {points.map((p) => (
            <g key={p.month}>
              <circle cx={p.x} cy={p.y} r="6" fill="#1e5c45" stroke="#fff" strokeWidth="2.5" />
              <text
                x={p.x}
                y={height - 10}
                textAnchor="middle"
                className="fill-[#6b7a72]"
                fontSize="13"
                fontWeight="700"
              >
                {p.month}
              </text>
              <text
                x={p.x}
                y={p.y - 14}
                textAnchor="middle"
                className="fill-[#1c2b24]"
                fontSize="13"
                fontWeight="700"
              >
                {p.count}
              </text>
            </g>
          ))}
        </svg>
        <p className="mt-2 text-xs text-ink-muted">
          Indicadores reais chegam com o módulo <code>dashboard</code> (Fase 5).
        </p>
      </Card>
    </div>
  );
}
