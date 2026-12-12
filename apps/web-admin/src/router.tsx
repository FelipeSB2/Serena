import { useEffect, type ReactNode } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  useNavigate,
} from '@tanstack/react-router';
import { AdminShell } from './components/admin-shell';
import { useAuth } from './auth';
import { LoginScreen } from './routes/login';
import { AgendaScreen } from './routes/agenda';
import { PatientsScreen } from './routes/patients';
import { PatientDetailScreen } from './routes/patient-detail';
import { PackagesScreen } from './routes/packages';
import { PaymentsScreen } from './routes/payments';
import { ReportsScreen } from './routes/reports';
import { AuditScreen } from './routes/audit';
import { PrivacyScreen } from './routes/privacy';
import { NotificationsScreen } from './routes/notifications';
import { SettingsScreen } from './routes/settings';

function Redirect({ to }: { to: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    void navigate({ to, replace: true });
  }, [navigate, to]);
  return null;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Redirect to="/entrar" />;
  return <>{children}</>;
}

function RootLayout() {
  return (
    <AdminShell>
      <Outlet />
    </AdminShell>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/entrar',
  component: LoginScreen,
});

const agendaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agenda',
  component: () => (
    <RequireAuth>
      <AgendaScreen />
    </RequireAuth>
  ),
});

const patientsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pacientes',
  component: () => (
    <RequireAuth>
      <PatientsScreen />
    </RequireAuth>
  ),
});

const patientDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pacientes/$id',
  component: () => (
    <RequireAuth>
      <PatientDetailScreen />
    </RequireAuth>
  ),
});

const packagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pacotes',
  component: () => (
    <RequireAuth>
      <PackagesScreen />
    </RequireAuth>
  ),
});

const paymentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pagamentos',
  component: () => (
    <RequireAuth>
      <PaymentsScreen />
    </RequireAuth>
  ),
});

const reportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/relatorios',
  component: () => (
    <RequireAuth>
      <ReportsScreen />
    </RequireAuth>
  ),
});

const auditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auditoria',
  component: () => (
    <RequireAuth>
      <AuditScreen />
    </RequireAuth>
  ),
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacidade',
  component: () => (
    <RequireAuth>
      <PrivacyScreen />
    </RequireAuth>
  ),
});

const notificationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notificacoes',
  component: () => (
    <RequireAuth>
      <NotificationsScreen />
    </RequireAuth>
  ),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/configuracoes',
  component: () => (
    <RequireAuth>
      <SettingsScreen />
    </RequireAuth>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => <Redirect to="/agenda" />,
});

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '*',
  component: () => (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div>
        <p className="font-brand text-2xl font-semibold text-ink">Página não encontrada</p>
        <Link to="/agenda" className="mt-3 inline-block text-sm font-bold text-primary underline">
          Ir para a agenda
        </Link>
      </div>
    </div>
  ),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  agendaRoute,
  patientsRoute,
  patientDetailRoute,
  packagesRoute,
  paymentsRoute,
  reportsRoute,
  auditRoute,
  privacyRoute,
  notificationsRoute,
  settingsRoute,
  notFoundRoute,
]);

export const router = createRouter({ routeTree, basepath: '/admin' });
