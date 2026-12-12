/** Tokens DI do dashboard (M13, F4.2). */
export const DASHBOARD_TOKENS = {
  STORE: Symbol('DashboardStore'),
  TIMEZONE_DIRECTORY: Symbol('DashboardTimezoneDirectory'),
  SUMMARY: Symbol('GetDashboard'),
  REPORT: Symbol('GetReport'),
} as const;
