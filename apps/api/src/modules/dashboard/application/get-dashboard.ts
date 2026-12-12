import type { DashboardReport, DashboardStore, TimezoneDirectory } from './ports';

/**
 * dashboard (M13, F4.2) — indicadores + próximos + pendências de fechamento
 * em UMA chamada (painel < 1 s, §7 M13). Fuso IANA da profissional (D-14).
 */
export class GetDashboard {
  constructor(
    private readonly store: DashboardStore,
    private readonly timezones: TimezoneDirectory,
  ) {}

  async execute(professionalId: string): Promise<DashboardReport> {
    const timeZone = (await this.timezones.getTimezone(professionalId)) ?? 'UTC';
    const [summary, upcoming, overdue] = await Promise.all([
      this.store.summary({ professionalId, timeZone }),
      this.store.upcoming({ professionalId, timeZone, limit: 5 }),
      this.store.overdue({ professionalId, timeZone, limit: 10 }),
    ]);
    return { summary, upcoming, overdue };
  }
}
