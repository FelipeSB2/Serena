import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type { Database } from '../shared-kernel/public-api';
import { GetDashboard } from './application/get-dashboard';
import { GetReport } from './application/get-report';
import type { TimezoneDirectory } from './application/ports';
import { PgDashboardStore } from './infrastructure/pg-dashboard-store';
import { DashboardController } from './interface/dashboard.controller';
import { DASHBOARD_TOKENS } from './interface/tokens';

/**
 * dashboard (M13, F4.2) — somente leitura: indicadores, relatórios e CSV.
 * O fuso vem do módulo professionals (adapter injetado pelo composition root
 * — padrão das portas estruturais; dashboard não importa professionals).
 */
@Module({})
export class DashboardModule {
  static register(options: { timezoneDirectoryProvider: Provider }): DynamicModule {
    return {
      module: DashboardModule,
      controllers: [DashboardController],
      providers: [
        options.timezoneDirectoryProvider,
        {
          provide: DASHBOARD_TOKENS.STORE,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgDashboardStore(db),
        },
        {
          provide: DASHBOARD_TOKENS.SUMMARY,
          inject: [DASHBOARD_TOKENS.STORE, DASHBOARD_TOKENS.TIMEZONE_DIRECTORY],
          useFactory: (store: PgDashboardStore, tz: TimezoneDirectory) =>
            new GetDashboard(store, tz),
        },
        {
          provide: DASHBOARD_TOKENS.REPORT,
          inject: [DASHBOARD_TOKENS.STORE, DASHBOARD_TOKENS.TIMEZONE_DIRECTORY],
          useFactory: (store: PgDashboardStore, tz: TimezoneDirectory) => new GetReport(store, tz),
        },
      ],
    };
  }
}
