import { useEffect, useMemo, useState } from 'react';
import {
  fetchAppointmentsReport,
  fetchDashboard,
  reportCsvUrl,
  type AppointmentReportRowView,
  type DashboardResponse,
} from '../api';
import { Card, CardTitle } from '@serena/ui';
import { CalendarDays, Download, TrendingUp, UsersRound, Wallet } from 'lucide-react';

/**
 * F4.2/F4.3 — Relatórios REAIS: indicadores de /v1/dashboard, série mensal de
 * /v1/reports/appointments e exportação CSV (fim da fixture demo).
 */
const DAY_MS = 86_400_000;

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shortMonth(key: string): string {
  const [, m] = key.split('-');
  const names = [
    'jan',
    'fev',
    'mar',
    'abr',
    'mai',
    'jun',
    'jul',
    'ago',
    'set',
    'out',
    'nov',
    'dez',
  ];
  return `${names[Number(m) - 1] ?? '?'} ${key.slice(2, 4)}`;
}

export function ReportsScreen() {
  const [dash, setDash] = useState<DashboardResponse | null>(null);
  const [rows, setRows] = useState<AppointmentReportRowView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Janela fixa por montagem (lazy init — mesma disciplina da agenda).
  const [{ from, to }] = useState(() => {
    const now = new Date();
    return {
      from: new Date(now.getTime() - 365 * DAY_MS),
      to: new Date(now.getTime() + 30 * DAY_MS),
    };
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [d, r] = await Promise.all([fetchDashboard(), fetchAppointmentsReport(from, to)]);
        if (!cancelled) {
          setDash(d);
          setRows(r);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Falha ao carregar.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  /** Série dos últimos 12 meses (com meses vazios — linha contínua). */
  const series = useMemo(() => {
    if (!rows) return [];
    const byMonth = new Map<string, number>();
    for (const r of rows) {
      const k = monthKey(new Date(r.date));
      byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
    }
    const out: { month: string; count: number }[] = [];
    const anchor = to; // fim da janela do relatório
    for (let i = 11; i >= 0; i--) {
      const d = new Date(anchor.getTime() - i * 30.4 * DAY_MS);
      const k = monthKey(d);
      out.push({ month: shortMonth(k), count: byMonth.get(k) ?? 0 });
    }
    return out;
  }, [rows, to]);

  if (error) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-brand text-3xl font-semibold text-ink">Relatórios</h1>
        <Card className="text-sm font-semibold text-ink-muted">{error}</Card>
      </div>
    );
  }

  const kpis = dash
    ? [
        {
          icon: CalendarDays,
          value: String(dash.summary.appointmentsNext7Days),
          label: 'Atendimentos (próximos 7 dias)',
        },
        { icon: UsersRound, value: String(dash.summary.activePatients), label: 'Pacientes ativos' },
        {
          icon: Wallet,
          value: `${dash.summary.walletCredits} sessões`,
          label: 'Créditos na carteira',
        },
        {
          icon: TrendingUp,
          value: String(dash.summary.overdueSessionsCount),
          label: 'Pendências de fechamento',
          alert: dash.summary.overdueSessionsCount > 0,
        },
      ]
    : [];

  const width = 560;
  const height = 200;
  const pad = 36;
  const max = Math.max(1, ...series.map((s) => s.count));
  const stepX = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;
  const points = series.map((s, i) => ({
    x: pad + i * stepX,
    y: height - pad - (s.count / max) * (height - pad * 2),
    ...s,
  }));
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L${points[points.length - 1]!.x},${height - pad} L${points[0]!.x},${height - pad} Z`
      : '';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Relatórios</h1>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={reportCsvUrl('appointments', from, to)}
            download="atendimentos.csv"
            className="flex items-center gap-2 rounded-pill border border-ink/10 bg-white px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Download className="size-4" aria-hidden="true" />
            CSV atendimentos
          </a>
          <a
            href={reportCsvUrl('financial', from, to)}
            download="financeiro.csv"
            className="flex items-center gap-2 rounded-pill border border-ink/10 bg-white px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Download className="size-4" aria-hidden="true" />
            CSV financeiro
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {kpis.map(({ icon: Icon, value, label, alert }) => (
          <Card key={label} className="flex items-center gap-4">
            <span
              className={`grid size-12 shrink-0 place-items-center rounded-full ${
                alert ? 'bg-block-orange text-amber-700' : 'bg-block-green text-primary'
              }`}
            >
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
        <CardTitle>Evolução dos Atendimentos (12 meses)</CardTitle>
        {dash === null ? (
          <p className="mt-4 text-sm font-semibold text-ink-muted">Carregando…</p>
        ) : (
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
            {points.length > 0 && (
              <>
                <path d={areaPath} fill="url(#areaFill)" />
                <path
                  d={linePath}
                  fill="none"
                  stroke="#2e9e6b"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                {points.map((p) => (
                  <g key={p.month}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="6"
                      fill="#1e5c45"
                      stroke="#fff"
                      strokeWidth="2.5"
                    />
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
                    {p.count > 0 && (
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
                    )}
                  </g>
                ))}
              </>
            )}
          </svg>
        )}
      </Card>

      <Card>
        <CardTitle>Pendências de fechamento</CardTitle>
        {dash === null ? (
          <p className="mt-4 text-sm font-semibold text-ink-muted">Carregando…</p>
        ) : dash.overdue.length === 0 ? (
          <p className="mt-4 text-sm font-semibold text-ink-muted">
            Nenhuma sessão vencida em aberto — tudo em ordem.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {dash.overdue.map((o) => (
              <li
                key={o.appointmentId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm"
              >
                <span className="font-semibold text-ink">{o.patientName}</span>
                <span className="text-ink-muted">
                  {new Intl.DateTimeFormat('pt-BR', {
                    timeZone: 'America/Sao_Paulo',
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(o.startsAt))}
                </span>
                <a href="/admin/agenda" className="font-bold text-primary underline">
                  Resolver na agenda
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
